export type ProjectStatus = "Completed" | "Ongoing" | "Proposed";
export type PublicationStatus = "Published" | "Archived" | "Draft";

export const ORG = {
  board: "FTE SSC Student Portal",
  council: "Faculty of Teacher Education Supreme Student Council",
  university: "Visayas State University — Baybay Campus",
  period: "AY 2026–2027 · First Semester",
  owner: "FTE-SSC",
  motto: "Transparency Creates Trust. Accountability Builds Leadership.",
} as const;

/**
 * Fixture version manifest: the single source of truth for the fixture ↔
 * generator contract. Bump the trailing revision whenever fixture ids, counts,
 * or shapes change. `scripts/generate-mock-documents.mjs` refuses to regenerate
 * PDFs against a mismatched version so stale documents can never ship silently,
 * and a future database adapter can report this same manifest per dataset.
 */
export const FIXTURE_VERSION = "2026.09.1" as const;

/** Monetary values are integer centavos so every derived total is exact. */
export const FUNDS = {
  openingCents: 12_000_000,
  inflowCents: 1_500_000,
  outflowCents: 11_126_480,
  committedCents: 1_550_000,
  spentCents: 11_126_480,
  availableCents: 823_520,
} as const;

export type Expense = {
  receipt: string;
  description: string;
  category: string;
  transacted: string;
  posted: string;
  amountCents: number;
  status: "Approved";
  filePath?: string;
};

export const EXPENSES: readonly Expense[] = [
  {
    receipt: "OR-2026-041",
    filePath: "/documents/OR-2026-041.pdf",
    description: "Teaching laboratory assessment materials",
    category: "Learning facilities",
    transacted: "05 Aug",
    posted: "07 Aug",
    amountCents: 1_245_000,
    status: "Approved",
  },
  {
    receipt: "OR-2026-040",
    filePath: "/documents/OR-2026-040.pdf",
    description: "Reading corner learning materials",
    category: "Student support",
    transacted: "02 Aug",
    posted: "04 Aug",
    amountCents: 1_832_050,
    status: "Approved",
  },
  {
    receipt: "OR-2026-039",
    filePath: "/documents/OR-2026-039.pdf",
    description: "Peer mentoring planning workshop",
    category: "Student engagement",
    transacted: "18 Aug",
    posted: "20 Aug",
    amountCents: 750_000,
    status: "Approved",
  },
  {
    receipt: "OR-2026-038",
    filePath: "/documents/OR-2026-038.pdf",
    description: "Campus clean-up supplies",
    category: "Operations",
    transacted: "27 Aug",
    posted: "29 Aug",
    amountCents: 527_575,
    status: "Approved",
  },
  {
    receipt: "OR-2026-037",
    filePath: "/documents/OR-2026-037.pdf",
    description: "Leadership training transport",
    category: "Training",
    transacted: "05 Sep",
    posted: "07 Sep",
    amountCents: 864_000,
    status: "Approved",
  },
  {
    receipt: "OR-2026-036",
    filePath: "/documents/OR-2026-036.pdf",
    description: "Council publication printing",
    category: "Communications",
    transacted: "18 Sep",
    posted: "20 Sep",
    amountCents: 678_955,
    status: "Approved",
  },
  {
    receipt: "OR-2026-035",
    filePath: "/documents/OR-2026-035.pdf",
    description: "Accessibility and lanyard materials",
    category: "Student services",
    transacted: "02 Oct",
    posted: "04 Oct",
    amountCents: 412_500,
    status: "Approved",
  },
  {
    receipt: "OR-2026-034",
    filePath: "/documents/OR-2026-034.pdf",
    description: "Student support contingency",
    category: "Student support",
    transacted: "15 Oct",
    posted: "17 Oct",
    amountCents: 816_400,
    status: "Approved",
  },
  {
    receipt: "OR-2026-033",
    filePath: "/documents/OR-2026-033.pdf",
    description: "Learning access toolkit materials",
    category: "Student support",
    transacted: "24 Oct",
    posted: "26 Oct",
    amountCents: 640_000,
    status: "Approved",
  },
  {
    receipt: "OR-2026-032",
    filePath: "/documents/OR-2026-032.pdf",
    description: "Digital portfolio lab equipment",
    category: "Learning facilities",
    transacted: "21 Sep",
    posted: "23 Sep",
    amountCents: 920_000,
    status: "Approved",
  },
  {
    receipt: "OR-2026-031",
    filePath: "/documents/OR-2026-031.pdf",
    description: "Community teaching clinic preparation",
    category: "Community engagement",
    transacted: "03 Nov",
    posted: "05 Nov",
    amountCents: 780_000,
    status: "Approved",
  },
  {
    receipt: "OR-2026-030",
    filePath: "/documents/OR-2026-030.pdf",
    description: "Student accessibility wayfinding materials",
    category: "Student services",
    transacted: "28 Oct",
    posted: "30 Oct",
    amountCents: 510_000,
    status: "Approved",
  },
  {
    receipt: "OR-2026-029",
    filePath: "/documents/OR-2026-029.pdf",
    description: "Practice teaching exchange logistics",
    category: "Training",
    transacted: "04 Nov",
    posted: "06 Nov",
    amountCents: 1_150_000,
    status: "Approved",
  },
] as const;

// Repo convention is honest-undefined + guarded use at the call site
// (cf. projectBySlug() returning undefined, `?? []` / `?.` guards in
// selectors and pages) rather than throw-on-empty invariants, so an empty
// EXPENSES ledger surfaces as `undefined` instead of a type lie.
export const LATEST_EXPENSE: Expense | undefined = EXPENSES[EXPENSES.length - 1];

export type Project = {
  id: string;
  slug: string;
  name: string;
  status: ProjectStatus;
  published: boolean;
  summary: string;
  /**
   * Durable opt-out for the public detail page. `undefined` (the common
   * case) resolves through resolveProjectDetailsPublic: Completed projects
   * default to public, Ongoing and Proposed default to hidden.
   */
  detailsPublic?: boolean;
  cardMetaPublic?: boolean;
  details?: ProjectDetails;
};

export type ProjectDetails = {
  publicSections?: { overview: boolean; results: boolean; evidence: boolean; documents: boolean };
  description: string;
  objectives: readonly string[];
  owner: string;
  budgetPlannedCents: number;
  budgetSpentCents: number;
  linkedReceipts?: readonly string[];
  linkedReceipt?: string;
  timeline: string;
  sdgs: string;
  currentStatus: string;
  accomplishment: readonly { value: string; label: string }[];
  photos: readonly string[];
  documents: readonly { id: string; label: string; filePath?: string }[];
};

/**
 * The legacy collection remains available to older routes. The term-aware
 * publication fixture enriches each project with its own status-appropriate
 * evidence in `public-board-fixture.ts`.
 */
export const PROJECTS: readonly Project[] = [
  {
    id: "PROJ-2026-001",
    slug: "project-basa",
    name: "Project Basa — Reading Corners for Future Teachers",
    status: "Completed",
    published: true,
    summary: "Three reading corners now support peer-led learning activities.",
    details: {
      description:
        "A learning-materials initiative that established three reading corners for future teachers.",
      objectives: [
        "Establish 3 reading corners for future teachers",
        "Organize donated and purchased learning materials",
        "Support peer-led reading activities",
      ],
      owner: "Learning Access Committee",
      budgetPlannedCents: 1_832_050,
      budgetSpentCents: 1_832_050,
      linkedReceipt: "OR-2026-040",
      timeline: "11 Aug 2026–04 Sep 2026",
      sdgs: "SDG 4 · Quality Education",
      currentStatus: "Completed · 100% · Reported 04 Sep 2026",
      accomplishment: [
        { value: "3", label: "reading corners completed" },
        { value: "420", label: "learning materials catalogued" },
        { value: "96", label: "student participants" },
      ],
      photos: [
        "Reading corner setup",
        "Learning materials cataloguing",
        "Peer reading session",
        "Volunteer orientation",
        "Accessibility review",
        "Completion walkthrough",
      ],
      documents: [
        {
          id: "PR-CUR-001",
          label: "Completion report PR-CUR-001",
          filePath: "/documents/PR-CUR-001.pdf",
        },
        { id: "RS-CUR-001", label: "Resolution RS-CUR-001", filePath: "/documents/RS-CUR-001.pdf" },
        { id: "OR-2026-040", label: "Receipt OR-2026-040", filePath: "/documents/OR-2026-040.pdf" },
      ],
    },
  },
  {
    id: "PROJ-2026-002",
    slug: "teaching-laboratory-revitalization",
    name: "Teaching Laboratory Revitalization",
    status: "Ongoing",
    published: true,
    summary: "A staged refresh of teaching-lab workstations and safety materials.",
    details: {
      description:
        "A phased improvement of shared teaching-lab workstations, storage, and safety materials.",
      objectives: [
        "Refresh 12 shared workstations",
        "Add accessible storage and safety signage",
        "Document each completed lab phase",
      ],
      owner: "Learning Facilities Committee",
      budgetPlannedCents: 1_900_000,
      budgetSpentCents: 1_245_000,
      linkedReceipt: "OR-2026-041",
      timeline: "12 Aug 2026–30 Oct 2026",
      sdgs: "SDG 4 · Quality Education · SDG 9 · Industry, Innovation and Infrastructure",
      currentStatus: "Ongoing · 66% · Update 30 Oct 2026",
      accomplishment: [
        { value: "8", label: "workstations refreshed" },
        { value: "2", label: "safety walkthroughs completed" },
      ],
      photos: ["Workstation refresh", "Safety signage review"],
      documents: [
        {
          id: "PR-CUR-002",
          label: "Progress report PR-CUR-002",
          filePath: "/documents/PR-CUR-002.pdf",
        },
        { id: "RS-CUR-002", label: "Resolution RS-CUR-002", filePath: "/documents/RS-CUR-002.pdf" },
        { id: "OR-2026-041", label: "Receipt OR-2026-041", filePath: "/documents/OR-2026-041.pdf" },
      ],
    },
  },
  {
    id: "PROJ-2026-003",
    slug: "peer-mentoring-hub",
    name: "Peer Mentoring Hub",
    status: "Proposed",
    published: true,
    summary: "A proposed peer-mentoring program for first-year education majors.",
    details: {
      description:
        "A proposed peer-mentoring program; the linked receipt records planning-workshop costs before the full request is reviewed.",
      objectives: [
        "Recruit 24 peer mentors",
        "Offer three guided study cohorts",
        "Measure participation and referral needs",
      ],
      owner: "Student Development Committee",
      budgetPlannedCents: 1_600_000,
      budgetSpentCents: 750_000,
      linkedReceipt: "OR-2026-039",
      timeline: "15 Oct 2026–12 Dec 2026",
      sdgs: "SDG 4 · Quality Education · SDG 10 · Reduced Inequalities",
      currentStatus: "Proposed · planning spend recorded · Review scheduled 12 Sep 2026",
      accomplishment: [{ value: "3", label: "mentor cohorts planned" }],
      photos: ["Mentor orientation plan"],
      documents: [
        {
          id: "PR-CUR-003",
          label: "Proposal brief PR-CUR-003",
          filePath: "/documents/PR-CUR-003.pdf",
        },
        { id: "RS-CUR-003", label: "Resolution RS-CUR-003", filePath: "/documents/RS-CUR-003.pdf" },
        { id: "OR-2026-039", label: "Receipt OR-2026-039", filePath: "/documents/OR-2026-039.pdf" },
      ],
    },
  },
  {
    id: "PROJ-2026-004",
    slug: "learning-access-toolkit",
    name: "Learning Access Toolkit",
    status: "Completed",
    published: true,
    summary: "Portable lesson kits now support supervised practice in partner classrooms.",
    details: {
      description:
        "A learning-materials program that assembled portable lesson kits for supervised teaching practice.",
      objectives: [
        "Assemble 18 portable lesson kits",
        "Label reusable materials for shared checkout",
        "Document handoff and inventory checks",
      ],
      owner: "Learning Access Committee",
      budgetPlannedCents: 640_000,
      budgetSpentCents: 640_000,
      linkedReceipt: "OR-2026-033",
      timeline: "20 Oct 2026–28 Nov 2026",
      sdgs: "SDG 4 · Quality Education",
      currentStatus: "Completed · 100% · Reported 28 Nov 2026",
      accomplishment: [
        { value: "18", label: "lesson kits assembled" },
        { value: "12", label: "practice classrooms supported" },
        { value: "54", label: "checkout records logged" },
      ],
      photos: ["Toolkit assembly", "Classroom kit handoff", "Inventory review"],
      documents: [
        {
          id: "LIQ-2026-033",
          label: "Learning Access Toolkit liquidation LIQ-2026-033",
          filePath: "/documents/LIQ-2026-033.pdf",
        },
        { id: "OR-2026-033", label: "Receipt OR-2026-033", filePath: "/documents/OR-2026-033.pdf" },
      ],
    },
  },
  {
    id: "PROJ-2026-005",
    slug: "digital-portfolio-lab",
    name: "Digital Portfolio Lab",
    status: "Ongoing",
    published: true,
    summary: "A staged lab build gives future teachers an accessible home for teaching portfolios.",
    details: {
      description:
        "A phased lab upgrade that equips students to build and review accessible digital teaching portfolios.",
      objectives: [
        "Configure 10 portfolio workstations",
        "Publish an accessible portfolio starter kit",
        "Run two guided portfolio clinics",
      ],
      owner: "Learning Facilities Committee",
      budgetPlannedCents: 1_400_000,
      budgetSpentCents: 920_000,
      linkedReceipt: "OR-2026-032",
      timeline: "21 Sep 2026–10 Dec 2026",
      sdgs: "SDG 4 · Quality Education · SDG 9 · Industry, Innovation and Infrastructure",
      currentStatus: "Ongoing · 68% · Update 10 Dec 2026",
      accomplishment: [
        { value: "10", label: "portfolio workstations configured" },
        { value: "2", label: "portfolio clinics scheduled" },
        { value: "1", label: "accessible starter kit published" },
      ],
      photos: ["Portfolio workstation setup", "Accessibility audit", "Clinic facilitation"],
      documents: [
        {
          id: "LIQ-2026-032",
          label: "Digital Portfolio Lab progress ledger LIQ-2026-032",
          filePath: "/documents/LIQ-2026-032.pdf",
        },
        { id: "OR-2026-032", label: "Receipt OR-2026-032", filePath: "/documents/OR-2026-032.pdf" },
      ],
    },
  },
  {
    id: "PROJ-2026-006",
    slug: "community-teaching-clinic",
    name: "Community Teaching Clinic",
    status: "Proposed",
    published: true,
    summary:
      "A proposed clinic would pair education majors with local teachers for lesson-design support.",
    details: {
      description:
        "A proposed community teaching clinic; the planning allocation funds route mapping and facilitator preparation before committee review.",
      objectives: [
        "Plan three lesson-design clinics",
        "Coordinate six community teacher partners",
        "Measure referral and follow-up needs",
      ],
      owner: "Community Engagement Committee",
      budgetPlannedCents: 1_200_000,
      budgetSpentCents: 780_000,
      linkedReceipt: "OR-2026-031",
      timeline: "03 Nov 2026–12 Dec 2026",
      sdgs: "SDG 3 · Good Health and Well-being · SDG 4 · Quality Education",
      currentStatus: "Proposed · planning spend recorded · Review scheduled 11 Dec 2026",
      accomplishment: [
        { value: "3", label: "clinic sessions planned" },
        { value: "6", label: "teacher partners mapped" },
      ],
      photos: ["Clinic route plan", "Facilitator briefing", "Lesson-design agenda"],
      documents: [
        {
          id: "LIQ-2026-031",
          label: "Community Teaching Clinic planning ledger LIQ-2026-031",
          filePath: "/documents/LIQ-2026-031.pdf",
        },
        { id: "OR-2026-031", label: "Receipt OR-2026-031", filePath: "/documents/OR-2026-031.pdf" },
      ],
    },
  },
  {
    id: "PROJ-2026-007",
    slug: "student-accessibility-wayfinding",
    name: "Student Accessibility Wayfinding",
    status: "Completed",
    published: true,
    summary:
      "Clearer room signs and accessible routes now guide students through shared learning spaces.",
    details: {
      description:
        "An accessibility improvement that refreshed room signs, route markers, and tactile wayfinding across shared learning spaces.",
      objectives: [
        "Install accessible room and route signs",
        "Audit five high-traffic learning paths",
        "Publish a maintenance handoff checklist",
      ],
      owner: "Student Services Committee",
      budgetPlannedCents: 510_000,
      budgetSpentCents: 510_000,
      linkedReceipt: "OR-2026-030",
      timeline: "28 Oct 2026–25 Nov 2026",
      sdgs: "SDG 10 · Reduced Inequalities · SDG 11 · Sustainable Cities and Communities",
      currentStatus: "Completed · 100% · Reported 25 Nov 2026",
      accomplishment: [
        { value: "26", label: "accessible signs installed" },
        { value: "5", label: "learning paths audited" },
        { value: "1", label: "maintenance checklist published" },
      ],
      photos: ["Route audit", "Signage installation", "Accessibility walkthrough"],
      documents: [
        {
          id: "LIQ-2026-030",
          label: "Accessibility Wayfinding completion ledger LIQ-2026-030",
          filePath: "/documents/LIQ-2026-030.pdf",
        },
        { id: "OR-2026-030", label: "Receipt OR-2026-030", filePath: "/documents/OR-2026-030.pdf" },
      ],
    },
  },
  {
    id: "PROJ-2026-008",
    slug: "practice-teaching-exchange",
    name: "Practice Teaching Exchange",
    status: "Ongoing",
    published: true,
    summary:
      "An exchange program is pairing student teachers across sections for supervised lesson feedback.",
    details: {
      description:
        "A phased exchange of supervised teaching observations and lesson-feedback sessions; the current allocation supports facilitator scheduling and transport.",
      objectives: [
        "Coordinate four cross-section lesson exchanges",
        "Train 16 peer observers",
        "Publish a shared feedback rubric",
      ],
      owner: "Academic Affairs Committee",
      budgetPlannedCents: 1_800_000,
      budgetSpentCents: 1_150_000,
      linkedReceipt: "OR-2026-029",
      timeline: "04 Nov 2026–12 Dec 2026",
      sdgs: "SDG 4 · Quality Education · SDG 17 · Partnerships for the Goals",
      currentStatus: "Ongoing · 64% · Update 12 Dec 2026",
      accomplishment: [
        { value: "4", label: "lesson exchanges scheduled" },
        { value: "16", label: "peer observers briefed" },
        { value: "1", label: "feedback rubric drafted" },
      ],
      photos: ["Exchange scheduling", "Observer briefing", "Lesson feedback review"],
      documents: [
        {
          id: "LIQ-2026-029",
          label: "Practice Teaching Exchange planning ledger LIQ-2026-029",
          filePath: "/documents/LIQ-2026-029.pdf",
        },
        { id: "OR-2026-029", label: "Receipt OR-2026-029", filePath: "/documents/OR-2026-029.pdf" },
      ],
    },
  },
] as const;

export type Officer = {
  id: string;
  name: string;
  position: string;
  committee: string;
  email: string;
  officeHours: string;
  present: number;
  late: number;
  excused: number;
  unexcused: number;
  attended: number;
  total: number;
  percentage: number;
};

export const MEETINGS = [
  "31 Aug 2026",
  "07 Sep 2026",
  "14 Sep 2026",
  "21 Sep 2026",
  "28 Sep 2026",
  "05 Oct 2026",
  "12 Oct 2026",
  "19 Oct 2026",
  "26 Oct 2026",
  "02 Nov 2026",
] as const;

export type AttendanceStatus = "Present" | "Late" | "Excused" | "Unexcused";
export const OFFICER_MEETINGS: Readonly<Record<string, readonly AttendanceStatus[]>> = {
  A: [
    "Present",
    "Present",
    "Present",
    "Present",
    "Late",
    "Present",
    "Present",
    "Present",
    "Present",
    "Present",
  ],
  B: [
    "Present",
    "Present",
    "Excused",
    "Present",
    "Late",
    "Present",
    "Present",
    "Present",
    "Present",
    "Present",
  ],
  C: [
    "Present",
    "Present",
    "Late",
    "Present",
    "Excused",
    "Present",
    "Present",
    "Unexcused",
    "Present",
    "Present",
  ],
  D: [
    "Present",
    "Late",
    "Present",
    "Excused",
    "Present",
    "Present",
    "Unexcused",
    "Present",
    "Unexcused",
    "Present",
  ],
};

type OfficerProfile = Omit<
  Officer,
  "present" | "late" | "excused" | "unexcused" | "attended" | "total" | "percentage"
>;

const OFFICER_PROFILES: readonly OfficerProfile[] = [
  {
    id: "A",
    name: "Mara Calder",
    position: "President",
    committee: "Executive Committee",
    email: "mara.calder@fte-ssc.example",
    officeHours: "Mon 1–3 PM",
  },
  {
    id: "B",
    name: "Nico Solis",
    position: "Vice President",
    committee: "Internal Affairs",
    email: "nico.solis@fte-ssc.example",
    officeHours: "Tue 10 AM–12 PM",
  },
  {
    id: "C",
    name: "Rhea Quill",
    position: "Secretary",
    committee: "Documentation Committee",
    email: "rhea.quill@fte-ssc.example",
    officeHours: "Wed 2–4 PM",
  },
  {
    id: "D",
    name: "Tomas Vale",
    position: "Treasurer",
    committee: "Finance Committee",
    email: "tomas.vale@fte-ssc.example",
    officeHours: "Thu 9–11 AM",
  },
];

function countAttendance(statuses: readonly AttendanceStatus[], status: AttendanceStatus): number {
  return statuses.filter((candidate) => candidate === status).length;
}

export const OFFICERS: readonly Officer[] = OFFICER_PROFILES.map((profile) => {
  const statuses = OFFICER_MEETINGS[profile.id] ?? [];
  const present = countAttendance(statuses, "Present");
  const late = countAttendance(statuses, "Late");
  const excused = countAttendance(statuses, "Excused");
  const unexcused = countAttendance(statuses, "Unexcused");
  const attended = present + late;
  const total = statuses.length;

  return {
    ...profile,
    present,
    late,
    excused,
    unexcused,
    attended,
    total,
    percentage: total ? Math.round((attended / total) * 100) : 0,
  };
});

export type DocumentRecord = {
  id: string;
  title: string;
  type: string;
  date: string;
  status: PublicationStatus;
  filePath?: string;
};

export const OFFICIAL_RECORDS: readonly DocumentRecord[] = [
  {
    id: "EO-2026-08-01",
    filePath: "/documents/EO-2026-08-01.pdf",
    title: "Executive Order 2026-08-01: Committee Assignments",
    type: "Executive Order",
    date: "08 Aug 2026",
    status: "Published",
  },
  {
    id: "MIN-2026-09-14",
    filePath: "/documents/MIN-2026-09-14.pdf",
    title: "Regular Council Meeting Minutes",
    type: "Minutes",
    date: "15 Sep 2026",
    status: "Published",
  },
  {
    id: "MEMO-2026-08-02",
    filePath: "/documents/MEMO-2026-08-02.pdf",
    title: "Memorandum: Semester Publishing Schedule",
    type: "Memorandum",
    date: "18 Aug 2026",
    status: "Published",
  },
] as const;

export const REPORTS: readonly DocumentRecord[] = [
  {
    id: "AR-2026-27",
    filePath: "/documents/AR-2026-27.pdf",
    title: "Annual Accomplishment Report AY 2026–2027",
    type: "Annual Report",
    date: "10 Sep 2026",
    status: "Published",
  },
  {
    id: "AFR-2026-27",
    filePath: "/documents/AFR-2026-27.pdf",
    title: "Annual Financial Report AY 2026–2027",
    type: "Financial Report",
    date: "12 Sep 2026",
    status: "Published",
  },
  {
    id: "SP-2026-27",
    filePath: "/documents/SP-2026-27.pdf",
    title: "Strategic Plan AY 2026–2027",
    type: "Strategic Plan",
    date: "15 Aug 2026",
    status: "Published",
  },
  {
    id: "TR-2026-27",
    filePath: "/documents/TR-2026-27.pdf",
    title: "Transparency Report AY 2026–2027",
    type: "Transparency Report",
    date: "18 Sep 2026",
    status: "Published",
  },
] as const;

export type FinanceDocument = {
  id: string;
  title: string;
  format: string;
  date: string;
  status: PublicationStatus;
  filePath?: string;
};

export const FINANCE_DOCUMENTS: readonly FinanceDocument[] = [
  {
    id: "FR-2026-08-001",
    filePath: "/documents/FR-2026-08-001.pdf",
    title: "First Semester Financial Report",
    format: "PDF",
    date: "18 Sep 2026",
    status: "Published",
  },
  {
    id: "LIQ-2026-041",
    filePath: "/documents/LIQ-2026-041.pdf",
    title: "Teaching Laboratory Assessment Liquidation",
    format: "PDF",
    date: "07 Aug 2026",
    status: "Published",
  },
  {
    id: "DOC-OR-2026-041",
    filePath: "/documents/DOC-OR-2026-041.pdf",
    title: "Receipt OR-2026-041",
    format: "Image/PDF",
    date: "07 Aug 2026",
    status: "Published",
  },
  {
    id: "FR-2026-10-001",
    filePath: "/documents/FR-2026-10-001.pdf",
    title: "October Financial Ledger",
    format: "PDF",
    date: "31 Oct 2026",
    status: "Archived",
  },
  {
    id: "LIQ-2026-033",
    filePath: "/documents/LIQ-2026-033.pdf",
    title: "Learning Access Toolkit liquidation ledger",
    format: "PDF",
    date: "28 Nov 2026",
    status: "Published",
  },
  {
    id: "LIQ-2026-032",
    filePath: "/documents/LIQ-2026-032.pdf",
    title: "Digital Portfolio Lab progress ledger",
    format: "PDF",
    date: "10 Dec 2026",
    status: "Published",
  },
  {
    id: "LIQ-2026-031",
    filePath: "/documents/LIQ-2026-031.pdf",
    title: "Community Teaching Clinic planning ledger",
    format: "PDF",
    date: "05 Nov 2026",
    status: "Published",
  },
  {
    id: "LIQ-2026-030",
    filePath: "/documents/LIQ-2026-030.pdf",
    title: "Accessibility Wayfinding completion ledger",
    format: "PDF",
    date: "25 Nov 2026",
    status: "Published",
  },
  {
    id: "LIQ-2026-029",
    filePath: "/documents/LIQ-2026-029.pdf",
    title: "Practice Teaching Exchange planning ledger",
    format: "PDF",
    date: "12 Dec 2026",
    status: "Published",
  },
] as const;

export const ADMIN_RECORDS: readonly DocumentRecord[] = [
  ...OFFICIAL_RECORDS,
  ...REPORTS.map((record) => ({ ...record, type: "Report" as const })),
  ...FINANCE_DOCUMENTS.map((record) => ({
    id: record.id,
    title: record.title,
    type: "Finance",
    date: record.date,
    status: record.status,
    filePath: record.filePath,
  })),
  {
    id: "PR-CUR-001",
    filePath: "/documents/PR-CUR-001.pdf",
    title: "Project Basa Completion Report",
    type: "Project",
    date: "04 Sep 2026",
    status: "Published",
  },
  {
    id: "AC-2026-10-001",
    filePath: "/documents/AC-2026-10-001.pdf",
    title: "Officer Attendance — October 2026",
    type: "Attendance",
    date: "02 Nov 2026",
    status: "Published",
  },
  {
    id: "ANN-2026-08-001",
    filePath: "/documents/ANN-2026-08-001.pdf",
    title: "First-year orientation announcement",
    type: "Announcement",
    date: "08 Aug 2026",
    status: "Draft",
  },
] as const;

export type MessageStatus = "New" | "In review" | "Resolved";
export type Message = {
  id: string;
  sender: string;
  topic: string;
  message: string;
  status: MessageStatus;
  date: string;
};
export const MESSAGES: readonly Message[] = [
  {
    id: "FB-001",
    sender: "Anonymous",
    topic: "Funds",
    message: "Could each report have a download button?",
    status: "New",
    date: "18 Sep 2026, 9:10 AM",
  },
  {
    id: "FB-002",
    sender: "Student correspondent",
    topic: "Projects",
    message: "When will the next project update be published?",
    status: "In review",
    date: "17 Sep 2026, 3:40 PM",
  },
  {
    id: "FB-003",
    sender: "Anonymous",
    topic: "Records",
    message: "Please add a resolution filter.",
    status: "Resolved",
    date: "16 Sep 2026, 11:25 AM",
  },
] as const;

export const HERO_IMAGE = "https://www.vsu.edu.ph/images/VSU_main_gate_2025.JPG";
export const HERO_ALT = "The Visayas State University main gate, Baybay Campus";

export function formatMoney(cents: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}
