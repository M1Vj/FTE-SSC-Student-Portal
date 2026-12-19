import type { CouncilEvent } from "./events";

function withImages(event: CouncilEvent): CouncilEvent {
  return {
    ...event,
    published: true,
    images: [
      { src: event.cover, alt: event.imageDescription, caption: event.title, isCover: true },
      {
        src: "/images/projects/peer-mentor-workshop-cover.jpg",
        alt: "Students working together around workshop tables",
        caption: "Peer learning",
        isCover: false,
      },
      {
        src: "/images/projects/project-basa-cover.jpg",
        alt: "Students reading together in the reading room",
        caption: "Shared learning space",
        isCover: false,
      },
    ],
  };
}

export const CURRENT_EVENTS: readonly CouncilEvent[] = [
  {
    id: "EVT-2026-003",
    termId: "TERM-2026-2027-FIRST",
    slug: "future-teachers-learning-day",
    title: "Future Teachers’ Learning Day",
    date: "2026-09-03",
    location: "FTE Learning Commons",
    summary:
      "An afternoon of practice lessons, peer feedback, and ideas for a more inclusive classroom.",
    cover: "/images/projects/community-teaching-clinic-cover.jpg",
    imageDescription: "Students gathered for a classroom learning workshop",
    article: [
      {
        heading: "Learning by teaching",
        paragraphs: [
          "Future teachers worked in small groups to plan and deliver short lessons. Each group tried a different way to explain a familiar topic, from visual prompts to guided discussion.",
          "Peers took turns as learners and observers. Feedback focused on clear instructions, time for questions, and ways to include students who need additional support.",
        ],
      },
      {
        heading: "Ideas to take into practice",
        paragraphs: [
          "The closing discussion brought together lesson plans and reflections from the afternoon. Students shared what they would keep, what they would change, and what they wanted to test during their next teaching demonstration.",
        ],
      },
    ],
  },
  {
    id: "EVT-2026-002",
    termId: "TERM-2026-2027-FIRST",
    slug: "reading-corners-open-house",
    title: "Reading Corners Open House",
    date: "2026-08-27",
    location: "FTE Reading Room",
    summary:
      "Students explored the new reading corners and shared the books and resources they want to see next.",
    cover: "/images/projects/project-basa-cover.jpg",
    imageDescription: "A bright reading room with students, shelves and shared reading tables",
    article: [
      {
        heading: "A room for shared learning",
        paragraphs: [
          "The open house welcomed students into the reading corners for a relaxed afternoon of reading and conversation. Volunteers introduced the available materials and helped visitors find a place to study together.",
          "Students left suggestions for future additions, including practice-teaching references, accessible learning materials, and books for younger readers.",
        ],
      },
      {
        heading: "Keeping the space useful",
        paragraphs: [
          "The council gathered the suggestions into a reading-room wish list. The next step is to review available resources and identify which requests can be supported within the semester.",
        ],
      },
    ],
  },
  {
    id: "EVT-2026-001",
    termId: "TERM-2026-2027-FIRST",
    slug: "peer-mentors-workshop",
    title: "Peer Mentors Workshop",
    date: "2026-08-18",
    location: "FTE Seminar Room",
    summary:
      "Student volunteers practised listening, welcoming new classmates, and knowing when to ask for help.",
    cover: "/images/projects/peer-mentor-workshop-cover.jpg",
    imageDescription: "Students working together around tables in a workshop space",
    article: [
      {
        heading: "Starting with a conversation",
        paragraphs: [
          "Student volunteers explored the everyday questions that can make a first semester difficult. Groups practised welcoming conversations and discussed how to offer help without making assumptions about a classmate’s needs.",
        ],
      },
      {
        heading: "Support with clear boundaries",
        paragraphs: [
          "The workshop distinguished peer support from professional advice. Mentors discussed how to help students find the appropriate campus office and how to respect privacy when someone shares a concern.",
          "Volunteers finished by planning small-group introductions for incoming students and agreeing on a simple way to collect feedback after each session.",
        ],
      },
    ],
  },
].map(withImages);

export const HISTORICAL_EVENTS: readonly CouncilEvent[] = [
  {
    id: "EVT-2026-H01",
    termId: "TERM-2025-2026-SECOND",
    slug: "practice-teaching-reflections",
    title: "Practice Teaching Reflections",
    date: "2026-05-15",
    location: "FTE Seminar Room",
    summary:
      "A semester-end conversation about the lessons student teachers learned in the classroom.",
    cover: "/images/projects/practice-teaching-exchange-cover.jpg",
    imageDescription: "Student teachers sharing their classroom experiences",
    article: [
      {
        heading: "Making room for reflection",
        paragraphs: [
          "Student teachers brought one classroom experience to discuss with their peers. The conversation covered lesson preparation, adapting activities, and building confidence when a lesson does not go as planned.",
          "The group collected practical suggestions for the next cohort, with an emphasis on asking for feedback early and taking time to reflect after each teaching day.",
        ],
      },
    ],
  },
].map(withImages);
