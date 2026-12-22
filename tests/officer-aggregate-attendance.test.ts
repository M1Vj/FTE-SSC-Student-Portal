import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OfficerDirectory } from "../src/components/public/officer-directory";
import { fixturePublicBoardRepository } from "../src/domain/public-board-fixture";
import { attendanceBreakdown } from "../src/components/public/officers/attendance-breakdown";

describe("public officer aggregate attendance cards", () => {
  it.each([
    [4, 5, "80%"],
    [2, 3, "67%"],
    [0, 5, "0%"],
    [0, 8, "0%"],
    [0, 0, "no card summary"],
  ])("renders %i attended / %i held with %s", async (attendedCount, heldCount) => {
    const board = await fixturePublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("Expected fixture board");
    const person = board.publication.people[0];
    const publication = {
      ...board.publication,
      people: [person],
      appointments: board.publication.appointments.filter((row) => row.personId === person.id),
      meetings: [],
      attendance: [],
      officerAttendance: [{ personId: person.id, attendedCount, heldCount }],
    };
    const markup = renderToStaticMarkup(
      createElement(OfficerDirectory, { publication, term: board.term }),
    );
    if (heldCount > 0) {
      expect(markup).toContain('class="attendance-row"');
      const present = Math.round((attendedCount / heldCount) * 100);
      expect(markup).toContain(
        `<span class="attendance-label" aria-hidden="true">${present}% present</span>`,
      );
    } else {
      expect(markup).not.toContain('class="attendance-row"');
      expect(markup).toContain('class="officer-name-link"');
    }
    const summary = attendanceBreakdown([], { attendedCount, heldCount });
    for (const category of summary.categories.filter((category) => category.count > 0)) {
      expect(markup).toContain(`${category.label} ${category.count} · ${category.percentage}%`);
    }
    expect(markup).not.toContain("Unexcused");
  });

  it("preserves the fixture card rate and label without aggregate counts", async () => {
    const board = await fixturePublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("Expected fixture board");
    const markup = renderToStaticMarkup(createElement(OfficerDirectory, board));
    expect(markup).toContain(
      '<span class="attendance-label" aria-hidden="true">100% present</span>',
    );
    expect(markup).not.toContain("Attendance ·");
  });
});
