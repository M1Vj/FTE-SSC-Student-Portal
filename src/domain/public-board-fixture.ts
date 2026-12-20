import {
  EXPENSES,
  FINANCE_DOCUMENTS,
  MEETINGS,
  OFFICER_MEETINGS,
  OFFICERS,
  OFFICIAL_RECORDS,
  PROJECTS,
  REPORTS,
  type AttendanceStatus,
} from "./fixture";
import { PUBLIC_SITE_ACTIVITY_FIXTURE } from "./site-activity";
import {
  currentPublishedTerm,
  freezePublicBoardValue,
  publicationBackedTerms,
  resolveProjectDetailsPublic,
  resolveProjectCardMetaPublic,
  resolveProjectStory,
  resolvePublicBoard,
  resolvePublicEvent,
  resolvePublicEvents,
  type AcademicTermInput,
  type DurableProjectIdentity,
  type PublicBoardDataset,
  type PublicBoardRepository,
  type PublicPerson,
  type TermAttendance,
  type TermDocumentRecord,
  type TermExpense,
  type TermFinanceDocument,
  type TermMeeting,
  type TermProjectPublication,
  type TermPublication,
  type OfficerAppointment,
} from "./public-board";
import { CURRENT_EVENTS, HISTORICAL_EVENTS } from "./events-fixture";

export const COUNCIL_ID = "fte-ssc" as const;
export const CURRENT_TERM_ID = "TERM-2026-2027-FIRST" as const;
export const HISTORICAL_TERM_ID = "TERM-2025-2026-SECOND" as const;
export const MIDYEAR_TERM_ID = "TERM-2025-2026-MIDYEAR" as const;
export const CURRENT_TERM_SLUG = "ay-2026-2027-first-semester" as const;
export const HISTORICAL_TERM_SLUG = "ay-2025-2026-second-semester" as const;
export const MIDYEAR_TERM_SLUG = "ay-2025-2026-midyear" as const;

const currentTerm: AcademicTermInput = {
  id: CURRENT_TERM_ID,
  councilId: COUNCIL_ID,
  slug: CURRENT_TERM_SLUG,
  academicYear: "2026-2027",
  name: "First Semester",
  startsOn: "2026-08-01",
  endsOn: "2026-12-19",
  publicationStatus: "published",
};

const historicalTerm: AcademicTermInput = {
  id: HISTORICAL_TERM_ID,
  councilId: COUNCIL_ID,
  slug: HISTORICAL_TERM_SLUG,
  academicYear: "2025-2026",
  name: "Second Semester",
  startsOn: "2026-01-05",
  endsOn: "2026-05-30",
  publicationStatus: "published",
};

const midyearTerm: AcademicTermInput = {
  id: MIDYEAR_TERM_ID,
  councilId: COUNCIL_ID,
  slug: MIDYEAR_TERM_SLUG,
  academicYear: "2025-2026",
  name: "Midyear",
  startsOn: "2026-06-01",
  endsOn: "2026-07-31",
  publicationStatus: "published",
};

export const PUBLIC_TERMS = freezePublicBoardValue([
  currentTerm,
  historicalTerm,
  midyearTerm,
] as const);

const currentExpenses: readonly TermExpense[] = EXPENSES.map((expense) => ({
  ...expense,
  transacted: `${expense.transacted} 2026`,
  posted: `${expense.posted} 2026`,
  termId: CURRENT_TERM_ID,
  status: "Published" as const,
}));

const historicalExpenses: readonly TermExpense[] = [
  {
    receipt: "OR-2026-SECOND-01",
    filePath: "/documents/OR-2026-SECOND-01.pdf",
    description: "Peer tutoring materials",
    category: "Student support",
    transacted: "18 Mar 2026",
    posted: "20 Mar 2026",
    amountCents: 1_250_000,
    status: "Published",
    termId: HISTORICAL_TERM_ID,
  },
  {
    receipt: "OR-2026-SECOND-02",
    filePath: "/documents/OR-2026-SECOND-02.pdf",
    description: "Council assembly logistics",
    category: "Events",
    transacted: "04 Apr 2026",
    posted: "06 Apr 2026",
    amountCents: 850_000,
    status: "Published",
    termId: HISTORICAL_TERM_ID,
  },
  {
    receipt: "OR-2026-SECOND-03",
    filePath: "/documents/OR-2026-SECOND-03.pdf",
    description: "Resource exchange transport",
    category: "Operations",
    transacted: "16 Apr 2026",
    posted: "18 Apr 2026",
    amountCents: 1_100_000,
    status: "Published",
    termId: HISTORICAL_TERM_ID,
  },
  {
    receipt: "OR-2026-SECOND-04",
    filePath: "/documents/OR-2026-SECOND-04.pdf",
    description: "Reading caravan materials",
    category: "Community engagement",
    transacted: "02 May 2026",
    posted: "04 May 2026",
    amountCents: 1_000_000,
    status: "Published",
    termId: HISTORICAL_TERM_ID,
  },
];

const currentFinanceDocuments: readonly TermFinanceDocument[] = FINANCE_DOCUMENTS.map(
  (document) => ({
    ...document,
    termId: CURRENT_TERM_ID,
  }),
);

const historicalFinanceDocuments: readonly TermFinanceDocument[] = [
  {
    id: "FR-2025-26-SECOND",
    filePath: "/documents/FR-2025-26-SECOND.pdf",
    title: "Second Semester Financial Report AY 2025–2026",
    format: "PDF",
    date: "22 May 2026",
    status: "Archived",
    termId: HISTORICAL_TERM_ID,
  },
  {
    id: "LIQ-2025-26-SECOND",
    filePath: "/documents/LIQ-2025-26-SECOND.pdf",
    title: "Second Semester Disbursement Ledger",
    format: "PDF",
    date: "06 Apr 2026",
    status: "Archived",
    termId: HISTORICAL_TERM_ID,
  },
  {
    id: "DOC-OR-2026-SECOND-01",
    filePath: "/documents/DOC-OR-2026-SECOND-01.pdf",
    title: "Receipt OR-2026-SECOND-01",
    format: "Image/PDF",
    date: "20 Mar 2026",
    status: "Archived",
    termId: HISTORICAL_TERM_ID,
  },
  {
    id: "FR-2025-26-SECOND-ARCHIVE",
    filePath: "/documents/FR-2025-26-SECOND-ARCHIVE.pdf",
    title: "Second Semester Closing Ledger",
    format: "PDF",
    date: "30 May 2026",
    status: "Archived",
    termId: HISTORICAL_TERM_ID,
  },
];

const midyearExpenses: readonly TermExpense[] = [
  {
    receipt: "OR-2026-MY-001",
    filePath: "/documents/OR-2026-MY-001.pdf",
    description: "Learning commons reading kits",
    category: "Student support",
    transacted: "06 Jun 2026",
    posted: "08 Jun 2026",
    amountCents: 1_180_000,
    status: "Published",
    termId: MIDYEAR_TERM_ID,
  },
  {
    receipt: "OR-2026-MY-002",
    filePath: "/documents/OR-2026-MY-002.pdf",
    description: "Microteaching clinic materials",
    category: "Training",
    transacted: "18 Jun 2026",
    posted: "20 Jun 2026",
    amountCents: 925_000,
    status: "Published",
    termId: MIDYEAR_TERM_ID,
  },
  {
    receipt: "OR-2026-MY-003",
    filePath: "/documents/OR-2026-MY-003.pdf",
    description: "Peer mentor workshop supplies",
    category: "Student engagement",
    transacted: "03 Jul 2026",
    posted: "05 Jul 2026",
    amountCents: 640_000,
    status: "Published",
    termId: MIDYEAR_TERM_ID,
  },
  {
    receipt: "OR-2026-MY-004",
    filePath: "/documents/OR-2026-MY-004.pdf",
    description: "Community learning visit logistics",
    category: "Community engagement",
    transacted: "14 Jul 2026",
    posted: "16 Jul 2026",
    amountCents: 760_000,
    status: "Published",
    termId: MIDYEAR_TERM_ID,
  },
  {
    receipt: "OR-2026-MY-005",
    filePath: "/documents/OR-2026-MY-005.pdf",
    description: "Council records and access printing",
    category: "Communications",
    transacted: "24 Jul 2026",
    posted: "26 Jul 2026",
    amountCents: 445_000,
    status: "Published",
    termId: MIDYEAR_TERM_ID,
  },
];

const midyearFinanceDocuments: readonly TermFinanceDocument[] = [
  {
    id: "FR-2025-26-MIDYEAR",
    filePath: "/documents/FR-2025-26-MIDYEAR.pdf",
    title: "Midyear Financial Report AY 2025–2026",
    format: "PDF",
    date: "31 Jul 2026",
    status: "Archived",
    termId: MIDYEAR_TERM_ID,
  },
  {
    id: "LIQ-2026-MY-001",
    filePath: "/documents/LIQ-2026-MY-001.pdf",
    title: "Learning Commons Reading Kits Liquidation",
    format: "PDF",
    date: "08 Jun 2026",
    status: "Archived",
    termId: MIDYEAR_TERM_ID,
  },
  {
    id: "LIQ-2026-MY-002",
    filePath: "/documents/LIQ-2026-MY-002.pdf",
    title: "Microteaching Clinic Liquidation",
    format: "PDF",
    date: "20 Jun 2026",
    status: "Archived",
    termId: MIDYEAR_TERM_ID,
  },
  {
    id: "LIQ-2026-MY-003",
    filePath: "/documents/LIQ-2026-MY-003.pdf",
    title: "Peer Mentor Workshop Liquidation",
    format: "PDF",
    date: "05 Jul 2026",
    status: "Archived",
    termId: MIDYEAR_TERM_ID,
  },
  {
    id: "LIQ-2026-MY-004",
    filePath: "/documents/LIQ-2026-MY-004.pdf",
    title: "Community Learning Visit Liquidation",
    format: "PDF",
    date: "16 Jul 2026",
    status: "Archived",
    termId: MIDYEAR_TERM_ID,
  },
  {
    id: "LIQ-2026-MY-005",
    filePath: "/documents/LIQ-2026-MY-005.pdf",
    title: "Council Records and Access Printing Ledger",
    format: "PDF",
    date: "26 Jul 2026",
    status: "Archived",
    termId: MIDYEAR_TERM_ID,
  },
];

const currentProjects: readonly TermProjectPublication[] = PROJECTS.map((project) => ({
  ...project,
  detailsPublic: resolveProjectDetailsPublic(project.status, project.detailsPublic),
  cardMetaPublic: resolveProjectCardMetaPublic(project.cardMetaPublic),
  title: project.name,
  termId: CURRENT_TERM_ID,
}));

const historicalProjects: readonly TermProjectPublication[] = [
  {
    id: "PROJ-2025-SECOND-001",
    slug: "peer-tutoring-circles",
    name: "Peer Tutoring Circles",
    title: "Peer Tutoring Circles",
    status: "Completed",
    detailsPublic: true,
    cardMetaPublic: true,
    published: true,
    summary: "Peer tutors supported reading and lesson-planning practice.",
    termId: HISTORICAL_TERM_ID,
    details: {
      description: "A peer-led tutoring series for education majors preparing lesson plans.",
      objectives: ["Support weekly tutoring circles", "Share lesson-planning strategies"],
      owner: "Student Support Committee",
      budgetPlannedCents: 1_250_000,
      budgetSpentCents: 1_250_000,
      linkedReceipt: "OR-2026-SECOND-01",
      timeline: "20 Jan 2026–14 Feb 2026",
      sdgs: "SDG 4 · Quality Education · SDG 10 · Reduced Inequalities",
      currentStatus: "Completed · 100% · Reported 14 Feb 2026",
      accomplishment: [{ value: "6", label: "tutoring circles completed" }],
      photos: ["Tutor orientation", "Circle session"],
      documents: [
        {
          id: "PR-SECOND-001",
          label: "Completion report PR-SECOND-001",
          filePath: "/documents/PR-SECOND-001.pdf",
        },
        {
          id: "RS-SECOND-001",
          label: "Resolution RS-SECOND-001",
          filePath: "/documents/RS-SECOND-001.pdf",
        },
        {
          id: "OR-2026-SECOND-01",
          label: "Receipt OR-2026-SECOND-01",
          filePath: "/documents/OR-2026-SECOND-01.pdf",
        },
      ],
    },
  },
  {
    id: "PROJ-2025-SECOND-002",
    slug: "resource-exchange-network",
    name: "Resource Exchange Network",
    title: "Resource Exchange Network",
    status: "Ongoing",
    detailsPublic: false,
    cardMetaPublic: true,
    published: true,
    summary: "A shared catalog connected course-material exchanges across sections.",
    termId: HISTORICAL_TERM_ID,
    details: {
      description: "A shared catalog for exchanging reusable course materials across sections.",
      objectives: ["Catalog shared materials", "Coordinate section-level exchanges"],
      owner: "Academic Affairs Committee",
      budgetPlannedCents: 1_400_000,
      budgetSpentCents: 1_100_000,
      linkedReceipt: "OR-2026-SECOND-03",
      timeline: "02 Mar 2026–12 Apr 2026",
      sdgs: "SDG 4 · Quality Education · SDG 12 · Responsible Consumption and Production",
      currentStatus: "Ongoing · 79% · Update 12 Apr 2026",
      accomplishment: [{ value: "9", label: "course catalogs indexed" }],
      photos: ["Cataloging session"],
      documents: [
        {
          id: "PR-SECOND-002",
          label: "Progress report PR-SECOND-002",
          filePath: "/documents/PR-SECOND-002.pdf",
        },
        {
          id: "RS-SECOND-002",
          label: "Resolution RS-SECOND-002",
          filePath: "/documents/RS-SECOND-002.pdf",
        },
        {
          id: "OR-2026-SECOND-03",
          label: "Receipt OR-2026-SECOND-03",
          filePath: "/documents/OR-2026-SECOND-03.pdf",
        },
      ],
    },
  },
  {
    id: "PROJ-2025-SECOND-003",
    slug: "community-reading-caravan",
    name: "Community Reading Caravan",
    title: "Community Reading Caravan",
    status: "Proposed",
    detailsPublic: false,
    cardMetaPublic: true,
    published: true,
    summary: "A proposed outreach series for nearby elementary learners.",
    termId: HISTORICAL_TERM_ID,
    details: {
      description: "A proposed outreach series pairing education majors with reading volunteers.",
      objectives: ["Plan four reading stops", "Coordinate volunteer facilitators"],
      owner: "Community Engagement Committee",
      budgetPlannedCents: 1_500_000,
      budgetSpentCents: 1_000_000,
      linkedReceipt: "OR-2026-SECOND-04",
      timeline: "20 Apr 2026–16 May 2026",
      sdgs: "SDG 4 · Quality Education · SDG 17 · Partnerships for the Goals",
      currentStatus: "Proposed · planning spend recorded · Committee review 16 May 2026",
      accomplishment: [{ value: "4", label: "reading stops planned" }],
      photos: ["Outreach route plan"],
      documents: [
        {
          id: "PR-SECOND-003",
          label: "Proposal brief PR-SECOND-003",
          filePath: "/documents/PR-SECOND-003.pdf",
        },
        {
          id: "RS-SECOND-003",
          label: "Resolution RS-SECOND-003",
          filePath: "/documents/RS-SECOND-003.pdf",
        },
        {
          id: "OR-2026-SECOND-04",
          label: "Receipt OR-2026-SECOND-04",
          filePath: "/documents/OR-2026-SECOND-04.pdf",
        },
      ],
    },
  },
];

const midyearProjects: readonly TermProjectPublication[] = [
  {
    id: "PROJ-2025-MIDYEAR-001",
    slug: "learning-commons-reading-kits",
    name: "Learning Commons Reading Kits",
    title: "Learning Commons Reading Kits",
    status: "Completed",
    detailsPublic: true,
    cardMetaPublic: true,
    published: true,
    summary: "Three reading carts gave midyear learners a ready set of core texts.",
    termId: MIDYEAR_TERM_ID,
    details: {
      description: "Three reading carts stocked shared texts for practice-teaching classes.",
      objectives: ["Stock three reading carts", "Catalogue shared titles"],
      owner: "Learning Access Committee",
      budgetPlannedCents: 1_180_000,
      budgetSpentCents: 1_180_000,
      linkedReceipt: "OR-2026-MY-001",
      timeline: "04 Jun 2026–24 Jun 2026",
      sdgs: "SDG 4 · Quality Education · SDG 12 · Responsible Consumption and Production",
      currentStatus: "Completed · 100% · Reported 24 Jul 2026",
      accomplishment: [
        { value: "3", label: "reading carts stocked" },
        { value: "186", label: "titles catalogued" },
      ],
      photos: ["Cart assembly", "Cataloguing session"],
      documents: [
        {
          id: "PR-MY-001",
          label: "Completion report PR-MY-001",
          filePath: "/documents/PR-MY-001.pdf",
        },
        { id: "RS-MY-001", label: "Resolution RS-MY-001", filePath: "/documents/RS-MY-001.pdf" },
        {
          id: "OR-2026-MY-001",
          label: "Receipt OR-2026-MY-001",
          filePath: "/documents/OR-2026-MY-001.pdf",
        },
        {
          id: "LIQ-2026-MY-001",
          label: "Liquidation LIQ-2026-MY-001",
          filePath: "/documents/LIQ-2026-MY-001.pdf",
        },
      ],
    },
  },
  {
    id: "PROJ-2025-MIDYEAR-002",
    slug: "microteaching-clinic",
    name: "Microteaching Clinic",
    title: "Microteaching Clinic",
    status: "Ongoing",
    detailsPublic: false,
    cardMetaPublic: true,
    published: true,
    summary: "Practice-teaching teams are refining short lessons with peer feedback.",
    termId: MIDYEAR_TERM_ID,
    details: {
      description:
        "A clinic where practice-teaching teams rehearse lessons and review them together.",
      objectives: ["Run five lesson clinics", "Record peer feedback"],
      owner: "Academic Affairs Committee",
      budgetPlannedCents: 1_200_000,
      budgetSpentCents: 925_000,
      linkedReceipt: "OR-2026-MY-002",
      timeline: "15 Jun 2026–22 Jul 2026",
      sdgs: "SDG 3 · Good Health and Well-being · SDG 4 · Quality Education",
      currentStatus: "Ongoing · 77% · Update 22 Jul 2026",
      accomplishment: [{ value: "4", label: "lesson clinics completed" }],
      photos: ["Lesson rehearsal", "Peer review"],
      documents: [
        {
          id: "PR-MY-002",
          label: "Progress report PR-MY-002",
          filePath: "/documents/PR-MY-002.pdf",
        },
        {
          id: "MEMO-MY-001",
          label: "Memorandum MEMO-MY-001",
          filePath: "/documents/MEMO-MY-001.pdf",
        },
        {
          id: "OR-2026-MY-002",
          label: "Receipt OR-2026-MY-002",
          filePath: "/documents/OR-2026-MY-002.pdf",
        },
        {
          id: "LIQ-2026-MY-002",
          label: "Liquidation LIQ-2026-MY-002",
          filePath: "/documents/LIQ-2026-MY-002.pdf",
        },
      ],
    },
  },
  {
    id: "PROJ-2025-MIDYEAR-003",
    slug: "peer-mentor-workshop",
    name: "Peer Mentor Workshop",
    title: "Peer Mentor Workshop",
    status: "Proposed",
    detailsPublic: false,
    cardMetaPublic: true,
    published: true,
    summary: "A proposed workshop pairs incoming mentors with experienced facilitators.",
    termId: MIDYEAR_TERM_ID,
    details: {
      description:
        "A proposed workshop to align peer mentors on listening, referral, and facilitation.",
      objectives: ["Plan two mentor workshops", "Prepare a shared facilitation guide"],
      owner: "Student Engagement Committee",
      budgetPlannedCents: 960_000,
      budgetSpentCents: 640_000,
      linkedReceipt: "OR-2026-MY-003",
      timeline: "01 Jul 2026–29 Jul 2026",
      sdgs: "SDG 4 · Quality Education · SDG 10 · Reduced Inequalities",
      currentStatus: "Proposed · review scheduled 29 Jul 2026",
      accomplishment: [{ value: "18", label: "mentors in planning cohort" }],
      photos: ["Workshop outline", "Facilitator briefing"],
      documents: [
        {
          id: "PR-MY-003",
          label: "Proposal brief PR-MY-003",
          filePath: "/documents/PR-MY-003.pdf",
        },
        { id: "RS-MY-003", label: "Resolution RS-MY-003", filePath: "/documents/RS-MY-003.pdf" },
        {
          id: "OR-2026-MY-003",
          label: "Receipt OR-2026-MY-003",
          filePath: "/documents/OR-2026-MY-003.pdf",
        },
        {
          id: "LIQ-2026-MY-003",
          label: "Liquidation LIQ-2026-MY-003",
          filePath: "/documents/LIQ-2026-MY-003.pdf",
        },
      ],
    },
  },
  {
    id: "PROJ-2025-MIDYEAR-004",
    slug: "community-learning-link",
    name: "Community Learning Link",
    title: "Community Learning Link",
    status: "Ongoing",
    detailsPublic: false,
    cardMetaPublic: true,
    published: true,
    summary: "Education volunteers are preparing a short learning visit with a partner class.",
    termId: MIDYEAR_TERM_ID,
    details: {
      description:
        "A small learning visit that connects education volunteers with a partner class.",
      objectives: ["Prepare one learning visit", "Coordinate volunteer roles"],
      owner: "Community Engagement Committee",
      budgetPlannedCents: 1_000_000,
      budgetSpentCents: 760_000,
      linkedReceipt: "OR-2026-MY-004",
      timeline: "10 Jul 2026–31 Jul 2026",
      sdgs: "SDG 4 · Quality Education · SDG 17 · Partnerships for the Goals",
      currentStatus: "Ongoing · 68% · Update 31 Jul 2026",
      accomplishment: [{ value: "1", label: "partner class confirmed" }],
      photos: ["Visit plan", "Volunteer briefing"],
      documents: [
        {
          id: "PR-MY-004",
          label: "Progress report PR-MY-004",
          filePath: "/documents/PR-MY-004.pdf",
        },
        {
          id: "MIN-MY-001",
          label: "Meeting minutes MIN-MY-001",
          filePath: "/documents/MIN-MY-001.pdf",
        },
        {
          id: "OR-2026-MY-004",
          label: "Receipt OR-2026-MY-004",
          filePath: "/documents/OR-2026-MY-004.pdf",
        },
        {
          id: "LIQ-2026-MY-004",
          label: "Liquidation LIQ-2026-MY-004",
          filePath: "/documents/LIQ-2026-MY-004.pdf",
        },
      ],
    },
  },
  {
    id: "PROJ-2025-MIDYEAR-005",
    slug: "open-records-access-pack",
    name: "Open Records Access Pack",
    title: "Open Records Access Pack",
    status: "Completed",
    detailsPublic: true,
    cardMetaPublic: true,
    published: true,
    summary: "A compact records pack makes the council's midyear evidence easier to browse.",
    termId: MIDYEAR_TERM_ID,
    details: {
      description:
        "A records pack that groups the midyear resolutions, minutes, and financial evidence.",
      objectives: ["Index midyear evidence", "Print an accessible reference pack"],
      owner: "Documentation Committee",
      budgetPlannedCents: 445_000,
      budgetSpentCents: 445_000,
      linkedReceipt: "OR-2026-MY-005",
      timeline: "20 Jul 2026–28 Jul 2026",
      sdgs: "SDG 16 · Peace, Justice and Strong Institutions",
      currentStatus: "Completed · 100% · Reported 31 Jul 2026",
      accomplishment: [{ value: "24", label: "records indexed" }],
      photos: ["Index review", "Reference pack"],
      documents: [
        {
          id: "PR-MY-005",
          label: "Completion report PR-MY-005",
          filePath: "/documents/PR-MY-005.pdf",
        },
        { id: "RS-MY-005", label: "Resolution RS-MY-005", filePath: "/documents/RS-MY-005.pdf" },
        {
          id: "OR-2026-MY-005",
          label: "Receipt OR-2026-MY-005",
          filePath: "/documents/OR-2026-MY-005.pdf",
        },
        {
          id: "LIQ-2026-MY-005",
          label: "Liquidation LIQ-2026-MY-005",
          filePath: "/documents/LIQ-2026-MY-005.pdf",
        },
        {
          id: "FR-2025-26-MIDYEAR",
          label: "Financial report FR-2025-26-MIDYEAR",
          filePath: "/documents/FR-2025-26-MIDYEAR.pdf",
        },
      ],
    },
  },
];

const currentPortraits: Readonly<Record<string, string>> = {
  A: "/mock/officers/officer-1.webp",
  B: "/mock/officers/officer-2.webp",
  C: "/mock/officers/officer-3.webp",
  D: "/mock/officers/officer-4.webp",
};

const currentPeople: readonly PublicPerson[] = OFFICERS.map(({ id, name, email, officeHours }) => ({
  id,
  name,
  email,
  officeHours,
  portraitPath: currentPortraits[id],
}));

const historicalPeople: readonly PublicPerson[] = [
  {
    id: "H-A",
    name: "Liora Vale",
    email: "liora.vale.second@fte-ssc.example",
    officeHours: "Mon 9–11 AM",
  },
  {
    id: "H-B",
    name: "Paolo Rivas",
    email: "paolo.rivas.second@fte-ssc.example",
    officeHours: "Tue 1–3 PM",
  },
  {
    id: "H-C",
    name: "Nia Marlow",
    email: "nia.marlow.second@fte-ssc.example",
    officeHours: "Wed 10 AM–12 PM",
  },
  {
    id: "H-D",
    name: "Oren Dalis",
    email: "oren.dalis.second@fte-ssc.example",
    officeHours: "Thu 2–4 PM",
  },
];

const midyearPeople: readonly PublicPerson[] = [
  {
    id: "MY-A",
    name: "Tala Serrano",
    email: "tala.serrano.midyear@fte-ssc.example",
    officeHours: "Mon 10 AM–12 PM",
  },
  {
    id: "MY-B",
    name: "Ivo Mercado",
    email: "ivo.mercado.midyear@fte-ssc.example",
    officeHours: "Tue 1–3 PM",
  },
  {
    id: "MY-C",
    name: "Sela Navarro",
    email: "sela.navarro.midyear@fte-ssc.example",
    officeHours: "Wed 9–11 AM",
  },
  {
    id: "MY-D",
    name: "Bram Dizon",
    email: "bram.dizon.midyear@fte-ssc.example",
    officeHours: "Thu 2–4 PM",
  },
  {
    id: "MY-E",
    name: "Kira Santos",
    email: "kira.santos.midyear@fte-ssc.example",
    officeHours: "Fri 10 AM–12 PM",
  },
];

function appointmentsForTerm(
  termId: string,
  people: readonly PublicPerson[],
  positions: readonly string[],
  committees: readonly string[],
): readonly OfficerAppointment[] {
  return people.map((person, index) => ({
    id: `${termId}-APPT-${index + 1}`,
    termId,
    personId: person.id,
    position: positions[index] ?? "Member",
    committee: committees[index] ?? "Council Committee",
  }));
}

const currentAppointments = appointmentsForTerm(
  CURRENT_TERM_ID,
  currentPeople,
  OFFICERS.map((officer) => officer.position),
  OFFICERS.map((officer) => officer.committee),
);
const historicalAppointments = appointmentsForTerm(
  HISTORICAL_TERM_ID,
  historicalPeople,
  ["Chairperson", "Vice Chairperson", "Secretary", "Treasurer"],
  ["Executive Committee", "Internal Affairs", "Documentation Committee", "Finance Committee"],
);
const midyearAppointments = appointmentsForTerm(
  MIDYEAR_TERM_ID,
  midyearPeople,
  ["Chairperson", "Vice Chairperson", "Secretary", "Treasurer", "Member-at-Large"],
  [
    "Executive Committee",
    "Internal Affairs",
    "Documentation Committee",
    "Finance Committee",
    "Community Engagement Committee",
  ],
);

function meetingsForTerm(
  termId: string,
  dates: readonly string[],
  prefix: string,
): readonly TermMeeting[] {
  return dates.map((date, index) => ({ id: `${prefix}-${index + 1}`, termId, date }));
}

const currentMeetings = meetingsForTerm(CURRENT_TERM_ID, MEETINGS, "M-2026-FIRST");
const historicalMeetings = meetingsForTerm(
  HISTORICAL_TERM_ID,
  [
    "10 Jan 2026",
    "24 Jan 2026",
    "07 Feb 2026",
    "21 Feb 2026",
    "07 Mar 2026",
    "21 Mar 2026",
    "04 Apr 2026",
    "18 Apr 2026",
    "02 May 2026",
  ],
  "M-2025-SECOND",
);
const midyearMeetings = meetingsForTerm(
  MIDYEAR_TERM_ID,
  ["05 Jun 2026", "19 Jun 2026", "03 Jul 2026", "10 Jul 2026", "17 Jul 2026", "31 Jul 2026"],
  "M-2026-MIDYEAR",
);

function flattenAttendance(
  termId: string,
  meetings: readonly TermMeeting[],
  people: readonly PublicPerson[],
  statuses: Readonly<Record<string, readonly AttendanceStatus[]>>,
  omittedPairs: ReadonlySet<string> = new Set(),
): readonly TermAttendance[] {
  return people.flatMap((person, personIndex) =>
    meetings.flatMap((meeting, meetingIndex) => {
      if (omittedPairs.has(`${person.id}:${meeting.id}`)) return [];
      const personStatuses = statuses[person.id] ?? statuses[OFFICERS[personIndex]?.id ?? ""];
      const status = personStatuses?.[meetingIndex];
      if (!status) return [];
      return [
        {
          id: `${termId}-ATT-${personIndex + 1}-${meetingIndex + 1}`,
          termId,
          meetingId: meeting.id,
          personId: person.id,
          status,
        },
      ];
    }),
  );
}

const historicalStatuses: Readonly<Record<string, readonly AttendanceStatus[]>> = {
  "H-A": [
    "Present",
    "Present",
    "Present",
    "Present",
    "Late",
    "Present",
    "Present",
    "Present",
    "Present",
  ],
  "H-B": [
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
  "H-C": [
    "Present",
    "Present",
    "Late",
    "Present",
    "Unexcused",
    "Present",
    "Present",
    "Present",
    "Present",
  ],
  "H-D": [
    "Present",
    "Late",
    "Present",
    "Excused",
    "Present",
    "Unexcused",
    "Present",
    "Present",
    "Unexcused",
  ],
};

const midyearStatuses: Readonly<Record<string, readonly AttendanceStatus[]>> = {
  "MY-A": ["Present", "Present", "Present", "Present", "Late", "Present"],
  "MY-B": ["Present", "Late", "Present", "Present", "Excused", "Present"],
  "MY-C": ["Present", "Present", "Late", "Present", "Present", "Present"],
  "MY-D": ["Excused", "Present", "Present", "Late", "Present", "Present"],
  "MY-E": ["Present", "Unexcused", "Present", "Present", "Present", "Late"],
};

const currentAttendance = flattenAttendance(
  CURRENT_TERM_ID,
  currentMeetings,
  currentPeople,
  OFFICER_MEETINGS,
  new Set(["D:M-2026-FIRST-10"]),
);
const historicalAttendance = flattenAttendance(
  HISTORICAL_TERM_ID,
  historicalMeetings,
  historicalPeople,
  historicalStatuses,
);
const midyearAttendance = flattenAttendance(
  MIDYEAR_TERM_ID,
  midyearMeetings,
  midyearPeople,
  midyearStatuses,
);

function termRecords(
  termId: string,
  records: readonly {
    id: string;
    title: string;
    type: string;
    date: string;
    status: "Published" | "Archived" | "Draft";
    filePath?: string;
  }[],
): readonly TermDocumentRecord[] {
  return records.map((record) => ({
    ...record,
    termId,
    // Passthrough: a synthesized `/documents/${id}.pdf` would pass the
    // preview allowlist and reach the viewer iframe, implying a file exists.
    // Undefined falls through to the honest "preview unavailable" empty state.
    filePath: record.filePath,
  }));
}

const currentRecords = termRecords(CURRENT_TERM_ID, [
  ...OFFICIAL_RECORDS,
  {
    id: "PR-CUR-001",
    title: "Project Basa Completion Report",
    type: "Project",
    date: "04 Sep 2026",
    status: "Published",
  },
  {
    id: "RS-CUR-001",
    title: "Resolution RS-CUR-001: Reading Corner Allocation",
    type: "Resolution",
    date: "20 Aug 2026",
    status: "Published",
  },
  {
    id: "PR-CUR-002",
    title: "Teaching Laboratory Progress Report",
    type: "Project",
    date: "30 Oct 2026",
    status: "Published",
  },
  {
    id: "RS-CUR-002",
    title: "Resolution RS-CUR-002: Laboratory Refresh",
    type: "Resolution",
    date: "22 Aug 2026",
    status: "Published",
  },
  {
    id: "PR-CUR-003",
    title: "Peer Mentoring Hub Proposal Brief",
    type: "Project",
    date: "12 Sep 2026",
    status: "Published",
  },
  {
    id: "RS-CUR-003",
    title: "Resolution RS-CUR-003: Peer Mentoring Hub",
    type: "Resolution",
    date: "14 Sep 2026",
    status: "Published",
  },
  {
    id: "OTHER-CUR-001",
    title: "Semester publication index",
    type: "Other",
    date: "20 Sep 2026",
    status: "Published",
  },
]);

const currentReports = termRecords(CURRENT_TERM_ID, [
  ...REPORTS,
  {
    id: "OTHER-REPORT-CUR-001",
    title: "Semester evidence index",
    type: "Evidence Index",
    date: "20 Sep 2026",
    status: "Published",
  },
]);

const historicalRecords = termRecords(HISTORICAL_TERM_ID, [
  {
    id: "RS-SECOND-001",
    title: "Resolution: Peer Tutoring Circles",
    type: "Resolution",
    date: "18 Jan 2026",
    status: "Archived",
  },
  {
    id: "EO-SECOND-001",
    title: "Executive Order: Committee Assignments",
    type: "Executive Order",
    date: "10 Jan 2026",
    status: "Archived",
  },
  {
    id: "MIN-SECOND-001",
    title: "Second Semester Council Minutes",
    type: "Minutes",
    date: "08 Feb 2026",
    status: "Archived",
  },
  {
    id: "MEMO-SECOND-001",
    title: "Memorandum: Resource Exchange Schedule",
    type: "Memorandum",
    date: "02 Mar 2026",
    status: "Archived",
  },
  {
    id: "PR-SECOND-001",
    title: "Peer Tutoring Circles Completion Report",
    type: "Project",
    date: "14 Feb 2026",
    status: "Archived",
  },
  {
    id: "PR-SECOND-002",
    title: "Resource Exchange Network Progress Report",
    type: "Project",
    date: "12 Apr 2026",
    status: "Archived",
  },
  {
    id: "RS-SECOND-002",
    title: "Resolution: Resource Exchange Network",
    type: "Resolution",
    date: "04 Mar 2026",
    status: "Archived",
  },
  {
    id: "PR-SECOND-003",
    title: "Community Reading Caravan Proposal Brief",
    type: "Project",
    date: "16 May 2026",
    status: "Archived",
  },
  {
    id: "RS-SECOND-003",
    title: "Resolution: Community Reading Caravan",
    type: "Resolution",
    date: "22 Apr 2026",
    status: "Archived",
  },
  {
    id: "OTHER-SECOND-001",
    title: "Second Semester archive index",
    type: "Other",
    date: "30 May 2026",
    status: "Archived",
  },
]);

const historicalReports = termRecords(HISTORICAL_TERM_ID, [
  {
    id: "AR-SECOND-001",
    title: "Annual Accomplishment Report AY 2025–2026",
    type: "Annual Report",
    date: "22 May 2026",
    status: "Archived",
  },
  {
    id: "AFR-SECOND-001",
    title: "Annual Financial Report AY 2025–2026",
    type: "Financial Report",
    date: "23 May 2026",
    status: "Archived",
  },
  {
    id: "SP-SECOND-001",
    title: "Strategic Plan AY 2025–2026",
    type: "Strategic Plan",
    date: "12 Jan 2026",
    status: "Archived",
  },
  {
    id: "TR-SECOND-001",
    title: "Transparency Report AY 2025–2026",
    type: "Transparency Report",
    date: "30 May 2026",
    status: "Archived",
  },
  {
    id: "OTHER-REPORT-SECOND-001",
    title: "Second Semester evidence index",
    type: "Evidence Index",
    date: "30 May 2026",
    status: "Archived",
  },
]);

const midyearRecords = termRecords(MIDYEAR_TERM_ID, [
  {
    id: "EO-MY-001",
    title: "Executive Order: Midyear committee assignments",
    type: "Executive Order",
    date: "03 Jun 2026",
    status: "Archived",
  },
  {
    id: "RS-MY-001",
    title: "Resolution: Learning Commons Reading Kits",
    type: "Resolution",
    date: "08 Jun 2026",
    status: "Archived",
  },
  {
    id: "MEMO-MY-001",
    title: "Memorandum: Microteaching Clinic schedule",
    type: "Memorandum",
    date: "18 Jun 2026",
    status: "Archived",
  },
  {
    id: "RS-MY-003",
    title: "Resolution: Peer Mentor Workshop plan",
    type: "Resolution",
    date: "03 Jul 2026",
    status: "Archived",
  },
  {
    id: "MIN-MY-001",
    title: "Midyear council meeting minutes",
    type: "Minutes",
    date: "10 Jul 2026",
    status: "Archived",
  },
  {
    id: "RS-MY-005",
    title: "Resolution: Open Records Access Pack",
    type: "Resolution",
    date: "20 Jul 2026",
    status: "Archived",
  },
  {
    id: "PR-MY-001",
    title: "Learning Commons Reading Kits completion report",
    type: "Project",
    date: "24 Jul 2026",
    status: "Archived",
  },
  {
    id: "PR-MY-002",
    title: "Microteaching Clinic progress report",
    type: "Project",
    date: "22 Jul 2026",
    status: "Archived",
  },
  {
    id: "PR-MY-003",
    title: "Peer Mentor Workshop proposal brief",
    type: "Project",
    date: "29 Jul 2026",
    status: "Archived",
  },
  {
    id: "PR-MY-004",
    title: "Community Learning Link progress report",
    type: "Project",
    date: "31 Jul 2026",
    status: "Archived",
  },
  {
    id: "PR-MY-005",
    title: "Open Records Access Pack completion report",
    type: "Project",
    date: "28 Jul 2026",
    status: "Archived",
  },
  {
    id: "OTHER-MY-001",
    title: "Midyear publication index",
    type: "Other",
    date: "31 Jul 2026",
    status: "Archived",
  },
]);

const midyearReports = termRecords(MIDYEAR_TERM_ID, [
  {
    id: "SP-MY-001",
    title: "Midyear operating plan AY 2025–2026",
    type: "Strategic Plan",
    date: "05 Jun 2026",
    status: "Archived",
  },
  {
    id: "AR-MY-001",
    title: "Midyear accomplishment report AY 2025–2026",
    type: "Annual Report",
    date: "31 Jul 2026",
    status: "Archived",
  },
  {
    id: "AFR-MY-001",
    title: "Midyear financial report AY 2025–2026",
    type: "Financial Report",
    date: "31 Jul 2026",
    status: "Archived",
  },
  {
    id: "TR-MY-001",
    title: "Midyear transparency report AY 2025–2026",
    type: "Transparency Report",
    date: "31 Jul 2026",
    status: "Archived",
  },
  {
    id: "OTHER-REPORT-MIDYEAR-001",
    title: "Midyear evidence index",
    type: "Evidence Index",
    date: "31 Jul 2026",
    status: "Archived",
  },
]);

export const CURRENT_PUBLICATION: TermPublication = freezePublicBoardValue({
  id: "PUB-2026-2027-01",
  councilId: COUNCIL_ID,
  termId: CURRENT_TERM_ID,
  revision: 1,
  schemaVersion: 1,
  publishedAt: "2026-12-13T09:00:00.000Z",
  funds: {
    currency: "PHP",
    openingCents: 12_000_000,
    inflowCents: 1_500_000,
    outflowCents: 11_126_480,
    committedCents: 1_550_000,
    availableCents: 823_520,
    termId: CURRENT_TERM_ID,
  },
  expenses: freezePublicBoardValue(currentExpenses),
  financeDocuments: freezePublicBoardValue(currentFinanceDocuments),
  projects: freezePublicBoardValue(currentProjects),
  events: CURRENT_EVENTS,
  people: freezePublicBoardValue(currentPeople),
  appointments: freezePublicBoardValue(currentAppointments),
  meetings: freezePublicBoardValue(currentMeetings),
  attendance: freezePublicBoardValue(currentAttendance),
  records: freezePublicBoardValue(currentRecords),
  reports: freezePublicBoardValue(currentReports),
});

export const HISTORICAL_PUBLICATION: TermPublication = freezePublicBoardValue({
  id: "PUB-2025-2026-SECOND-01",
  councilId: COUNCIL_ID,
  termId: HISTORICAL_TERM_ID,
  revision: 3,
  schemaVersion: 1,
  publishedAt: "2026-06-01T09:00:00.000Z",
  funds: {
    currency: "PHP",
    openingCents: 8_000_000,
    inflowCents: 2_000_000,
    outflowCents: 4_200_000,
    committedCents: 300_000,
    availableCents: 5_500_000,
    termId: HISTORICAL_TERM_ID,
  },
  expenses: freezePublicBoardValue(historicalExpenses),
  financeDocuments: freezePublicBoardValue(historicalFinanceDocuments),
  projects: freezePublicBoardValue(historicalProjects),
  events: HISTORICAL_EVENTS,
  people: freezePublicBoardValue(historicalPeople),
  appointments: freezePublicBoardValue(historicalAppointments),
  meetings: freezePublicBoardValue(historicalMeetings),
  attendance: freezePublicBoardValue(historicalAttendance),
  records: freezePublicBoardValue(historicalRecords),
  reports: freezePublicBoardValue(historicalReports),
});

export const MIDYEAR_PUBLICATION: TermPublication = freezePublicBoardValue({
  id: "PUB-2025-2026-MIDYEAR-01",
  councilId: COUNCIL_ID,
  termId: MIDYEAR_TERM_ID,
  revision: 1,
  schemaVersion: 1,
  publishedAt: "2026-08-02T09:00:00.000Z",
  funds: {
    currency: "PHP",
    openingCents: 8_000_000,
    inflowCents: 1_200_000,
    outflowCents: 3_950_000,
    committedCents: 1_050_000,
    availableCents: 4_200_000,
    termId: MIDYEAR_TERM_ID,
  },
  expenses: freezePublicBoardValue(midyearExpenses),
  financeDocuments: freezePublicBoardValue(midyearFinanceDocuments),
  projects: freezePublicBoardValue(midyearProjects),
  events: [],
  people: freezePublicBoardValue(midyearPeople),
  appointments: freezePublicBoardValue(midyearAppointments),
  meetings: freezePublicBoardValue(midyearMeetings),
  attendance: freezePublicBoardValue(midyearAttendance),
  records: freezePublicBoardValue(midyearRecords),
  reports: freezePublicBoardValue(midyearReports),
});

export const DURABLE_PROJECT_IDENTITIES: readonly DurableProjectIdentity[] = freezePublicBoardValue(
  [...currentProjects, ...historicalProjects, ...midyearProjects].map((project) => ({
    id: project.id,
    slug: project.slug,
    title: project.title ?? project.name,
    detailsPublic: project.detailsPublic,
    cardMetaPublic: project.cardMetaPublic,
  })),
);

export const PUBLIC_BOARD_FIXTURE: PublicBoardDataset = freezePublicBoardValue({
  councilId: COUNCIL_ID,
  currentTermId: CURRENT_TERM_ID,
  terms: PUBLIC_TERMS,
  publications: freezePublicBoardValue([
    CURRENT_PUBLICATION,
    HISTORICAL_PUBLICATION,
    MIDYEAR_PUBLICATION,
  ]),
  projectIdentities: DURABLE_PROJECT_IDENTITIES,
});

/** Public-only fixture boundary used by the term-aware routes and focused tests. */
export const fixturePublicBoardRepository: PublicBoardRepository = {
  async getPublishedTerms() {
    return publicationBackedTerms(PUBLIC_BOARD_FIXTURE);
  },
  async getCurrentPublishedTerm() {
    return currentPublishedTerm(PUBLIC_BOARD_FIXTURE);
  },
  async getPublicBoard(termSlug?: string) {
    return resolvePublicBoard(PUBLIC_BOARD_FIXTURE, termSlug);
  },
  async getPublicEvents(termSlug?: string) {
    return resolvePublicEvents(PUBLIC_BOARD_FIXTURE, termSlug);
  },
  async getPublicEvent(eventSlug: string, termSlug?: string) {
    return resolvePublicEvent(PUBLIC_BOARD_FIXTURE, eventSlug, termSlug);
  },
  async getProjectStory(projectSlug: string, termSlug?: string) {
    return resolveProjectStory(PUBLIC_BOARD_FIXTURE, projectSlug, termSlug);
  },
  async getPublicSiteActivity() {
    return { ...PUBLIC_SITE_ACTIVITY_FIXTURE };
  },
};
